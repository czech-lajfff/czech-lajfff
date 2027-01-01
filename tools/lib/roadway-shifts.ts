// Výpočet posunů pruhů na mostech pro src/roads/roadwayShifts.json: u mostních hran grafu změří, jak daleko od osy
// končí nakreslená vozovka (geometrie src/world/Bridges.ts), a kde by dodávka v pruhu jela koly za obrubou o víc než
// 20 cm, posune pruhy dovnitř, vedle tramvajové koleje jen tak, aby se jí vůz nedotkl. Posun se k sousedním hranám rozkládá po 1 m na 10 m délky.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { decodeBase, decodeTerrain, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { EDGE, WAY } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { curveBridgeRail } from '../../src/roads/trackCurve';
import { angleDelta, laneOffset, lanesPerDirection } from '../../src/roads/trafficLogic';
import type { RoadwayShift } from '../../src/roads/roadwayShifts';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { joinRiver } from '../../src/world/riverPools.mjs';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRoads } from './road-files.mjs';

/** městský okruh: jeho mosty se posouvat nemají (přesah nejvýš asi 12 cm, u nájezdů jde o připojovací pruhy) */
const LEFT_ALONE = new Set(['Barrandovský most', 'Jižní spojka']);
/** silnice úzké už v datech (OSM id) */
const NARROW_IN_DATA = new Set([
  25192240, // lávka na Veslařský ostrov: jeden 3m pruh pro oba směry
  // obousměrné silnice, kde by vyhnutí obrubě tlačilo protijedoucí k sobě: míjení je důležitější než kolo u obruby
  21494322, // Nad Kolčavkou (dodávka 37 cm za obrubou)
  23018290, // Valčíkova (dodávka až 77 cm za obrubou)
]);
const leftAlone = (name: string, id: number) => LEFT_ALONE.has(name) || NARROW_IN_DATA.has(id);
/** bližší obruba u osy je jen spára na konci desky (m) */
const SEAM = 0.5;
/** polovina šířky dodávky a popelářského vozu s koly (m) */
const VAN = 0.97, WASTE = 1.26;
/** posouvá se jen silnice, kde by dodávka přejela obrubu o víc než tolik (m) */
const TOLERATED = 0.2;
/** nejmenší vzdálenost středu vnějšího pruhu od obruby: dodávka nejvýš na krajní čáře, popelář sotva za ní (m) */
const OUTER = 1.45;
/** rozestup středů pruhů (cíl a nejmenší) a nejmenší vzdálenost středu pruhu od středu mezi směry (m) */
const SPACING = 2.6, MIN_SPACING = 2.2, MIDDLE = 1.25;
/** krok vzorků podél hrany a náběh posunu (m posunu na m délky) */
const STEP = 4, SLOPE = 0.1;

/** polovina šířky tramvaje (jako TRAM_HALF v transit/tramClearance.ts) a rezerva na šikmost koleje mezi vzorky (m) */
const TRAM = 1.25, TRAM_GAP = 0.04, SHARED = TRAM + VAN;

/** úseky os tramvajových kolejí na mostech */
function tramSegments(root: string): number[][] {
  const base = decodeBase(unpackWorldSync(readFileSync(`${root}/world/base.bin`)));
  return base.bridgeRails.flatMap((rail) => {
    const p = curveBridgeRail(rail).p;
    return Array.from({ length: p.length / 2 - 1 }, (_, i) => [p[2 * i], p[2 * i + 1], p[2 * i + 2], p[2 * i + 3]]);
  });
}

type Triangle = { p: number[]; c: number };

/** nakreslené vodorovné plochy mostů s barvou vrcholu */
function bridgeSurface(root = 'public/data') {
  const read = (f: string) => readFileSync(`${root}/${f}`);
  const json = (f: string) => JSON.parse(read(f).toString());
  const base = decodeBase(unpackWorldSync(read('world/base.bin')));
  const grid = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const bridges = new Bridges(base, new Terrain(grid, base.bbox, new RiverMask(base.water, joinRiver(json('river.json'), json('river-levels.json')), base.bbox), 1));
  bridges.group.updateMatrixWorld(true);
  const cells = new Map<string, Triangle[]>(), v = new THREE.Vector3();
  bridges.group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    const { position, color } = mesh.geometry.attributes, index = mesh.geometry.index;
    const count = index ? index.count : position.count;
    for (let i = 0; i < count; i += 3) {
      const ids = [0, 1, 2].map((k) => index ? index.getX(i + k) : i + k);
      const p: number[] = [];
      for (const j of ids) { v.fromBufferAttribute(position, j).applyMatrix4(mesh.matrixWorld); p.push(v.x, v.y, v.z); }
      const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], wx = p[6] - p[0], wy = p[7] - p[1], wz = p[8] - p[2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      if (Math.abs(ny) < 0.9 * Math.hypot(nx, ny, nz) || !ny) continue;
      const t = { p, c: color ? color.getX(ids[0]) : (mesh.material as THREE.MeshBasicMaterial).color.r };
      for (let cx = Math.floor(Math.min(p[0], p[3], p[6]) / 4); cx <= Math.floor(Math.max(p[0], p[3], p[6]) / 4); cx++)
        for (let cz = Math.floor(Math.min(p[2], p[5], p[8]) / 4); cz <= Math.floor(Math.max(p[2], p[5], p[8]) / 4); cz++) {
          const k = `${cx},${cz}`;
          let list = cells.get(k);
          if (!list) cells.set(k, list = []);
          list.push(t);
        }
    }
  });
  /** nejvyšší vodorovná plocha v bodě v pásmu výšek */
  const at = (x: number, z: number, lo: number, hi: number): { y: number; c: number } | null => {
    let best: { y: number; c: number } | null = null;
    for (const { p, c: tone } of cells.get(`${Math.floor(x / 4)},${Math.floor(z / 4)}`) ?? []) {
      const d = (p[5] - p[8]) * (p[0] - p[6]) + (p[6] - p[3]) * (p[2] - p[8]);
      if (!d) continue;
      const a = ((p[5] - p[8]) * (x - p[6]) + (p[6] - p[3]) * (z - p[8])) / d;
      const b = ((p[8] - p[2]) * (x - p[6]) + (p[0] - p[6]) * (z - p[8])) / d, c = 1 - a - b;
      if (a < -1e-6 || b < -1e-6 || c < -1e-6) continue;
      const y = a * p[1] + b * p[4] + c * p[7];
      if (y >= lo && y <= hi && (!best || y > best.y)) best = { y, c: tone };
    }
    return best;
  };
  return at;
}

/** asfalt 0,06, kolejnice 0,18, bílá čára 0,61; chodník a římsa 0,25 */
const isRoad = (c: number) => c < 0.22 || c > 0.5;

interface Line {
  e: number; forward: boolean; way: number; from: number; to: number; len: number; n: number; base: number[];
  /** posun pruhů po vzorcích (m) */
  shift: number[][];
  /** vzorky na mostě: vzdálenost obruby vpravo a meze vlevo od osy (m) */
  right: (number | null)[]; left: number[];
}

export interface WayReport {
  way: number; name: string; metres: number;
  /** nejhorší přesah kola za obrubu (m) před a po; za krajní čáru (0,25 m před obrubou) po posunu */
  vanBefore: number; vanCurb: number; vanLine: number; wasteCurb: number; wasteLine: number;
  /** metry, kde jsou středy sousedních pruhů blíž než 2,5 m */
  tight: number; minSpacing: number;
}

export function computeRoadwayShifts(root = 'public/data'): { rows: RoadwayShift[]; report: WayReport[] } {
  const graph = new RoadGraph(readRoads(`${root}/roads.bin`));
  const { edges, nodes, ways, names } = graph.d;
  const pt = { x: 0, z: 0, h: 0 };
  const point = (l: { e: number; forward: boolean; len: number }, s: number) => {
    graph.pointAt(l.e, l.forward ? s : l.len - s, pt);
    return { x: pt.x, z: pt.z, h: l.forward ? pt.h : pt.h + Math.PI };
  };
  const lines: Line[] = [], from = new Map<number, Line[]>(), into = new Map<number, Line[]>();
  for (let e = 0; e < edges.way.length; e++) {
    const f = edges.flags[e], w = edges.way[e];
    if (!(f & (EDGE.CAR_F | EDGE.CAR_B)) || !(ways.flags[w] & WAY.AI)) continue;
    const oneway = (f & (EDGE.CAR_F | EDGE.CAR_B)) !== (EDGE.CAR_F | EDGE.CAR_B);
    const len = edges.len[e], n = Math.max(1, Math.ceil(len / STEP));
    const count = lanesPerDirection(ways.lanes[w], oneway);
    const base = Array.from({ length: count }, (_, k) => laneOffset(ways.w[w], ways.lanes[w], oneway, k));
    for (const forward of [true, false]) {
      if (!(f & (forward ? EDGE.CAR_F : EDGE.CAR_B))) continue;
      const line: Line = {
        e, forward, way: w, from: forward ? edges.a[e] : edges.b[e], to: forward ? edges.b[e] : edges.a[e], len, n, base,
        shift: Array.from({ length: n + 1 }, () => base.map(() => 0)), right: [], left: [],
      };
      lines.push(line);
      (from.get(line.from) ?? from.set(line.from, []).get(line.from)!).push(line);
      (into.get(line.to) ?? into.set(line.to, []).get(line.to)!).push(line);
    }
  }

  const at = bridgeSurface(root);
  // mostní vzorky pro hledání protisměrného pásu
  const onBridge = lines.filter((l) => edges.flags[l.e] & EDGE.BRIDGE);
  const samples = onBridge.map((line) => Array.from({ length: line.n + 1 }, (_, i) => {
    const margin = Math.min(0.5, line.len / 2);
    return point(line, Math.max(margin, Math.min(line.len - margin, i * line.len / line.n)));
  }));
  const grid = new Map<string, { x: number; z: number; h: number }[]>();
  const cellKey = (x: number, z: number) => `${Math.floor(x / 20)},${Math.floor(z / 20)}`;
  // i nemostní hrany v okolí mostů: protisměr na nájezdu
  const near = new Set<string>();
  for (const list of samples) for (const p of list) {
    for (let cx = -10; cx <= 10; cx++) for (let cz = -10; cz <= 10; cz++) near.add(cellKey(p.x + cx * 20, p.z + cz * 20));
  }
  for (const line of lines) {
    if (!near.has(cellKey(nodes.x[line.from], nodes.z[line.from])) && !near.has(cellKey(nodes.x[line.to], nodes.z[line.to]))) continue;
    for (let i = 0; i <= line.n; i++) {
      const p = point(line, i * line.len / line.n), k = cellKey(p.x, p.z);
      (grid.get(k) ?? grid.set(k, []).get(k)!).push({ x: p.x, z: p.z, h: p.h });
    }
  }
  /** vzdálenost osy protisměrného pásu vlevo (m) */
  const opposite = (p: { x: number; z: number; h: number }): number => {
    const rx = -Math.cos(p.h), rz = Math.sin(p.h);
    let gap = Infinity;
    for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
      for (const q of grid.get(cellKey(p.x + cx * 20, p.z + cz * 20)) ?? []) {
        if (Math.abs(angleDelta(q.h, p.h)) < 2.6) continue;
        const across = -((q.x - p.x) * rx + (q.z - p.z) * rz), along = (q.x - p.x) * Math.sin(p.h) + (q.z - p.z) * Math.cos(p.h);
        if (across > 2 && across < 16 && Math.abs(along) < STEP) gap = Math.min(gap, across);
      }
    }
    return gap;
  };

  const rails = tramSegments(root);
  /** kolmá poloha (vpravo +) nejbližší souběžné koleje vlevo od pruhu, nebo null */
  const tramAt = (p: { x: number; z: number; h: number }, lane: number): number | null => {
    const rx = -Math.cos(p.h), rz = Math.sin(p.h);
    let best: number | null = null;
    for (const [ax, az, bx, bz] of rails) {
      const dx = bx - ax, dz = bz - az, den = rx * dz - rz * dx;
      if (Math.abs(den) < 0.84 * Math.hypot(dx, dz)) continue;
      const lat = ((ax - p.x) * dz - (az - p.z) * dx) / den, t = ((ax - p.x) * rz - (az - p.z) * rx) / den;
      if (t >= 0 && t < 1 && lat > -8 && lat < lane + 1 && (best === null || lat > best)) best = lat;
    }
    return best;
  };
  /** nejmenší poloha středu vnějšího pruhu kvůli tramvaji: ani popelář se jí nedotkne, i za cenu kola u obruby; nikdy dál než dřív */
  const tramLimit = new Map<Line, number[]>();

  const affected = new Set<number>();
  onBridge.forEach((line, j) => {
    const oneway = !lines.some((o) => o.e === line.e && o.forward !== line.forward);
    // jeden společný pruh pro oba směry je úzký už v datech
    if (!oneway && ways.lanes[line.way] < 2) return;
    if (leftAlone(names[ways.name[line.way]] ?? '', ways.id[line.way])) return;
    const raw = samples[j].map((p) => {
      // vpravo od směru (sin h, cos h) je (−cos h, sin h)
      const rx = -Math.cos(p.h), rz = Math.sin(p.h);
      const axis = at(p.x, p.z, -5, 60);
      if (!axis || !isRoad(axis.c)) return { right: null, left: 0 };
      const reach = (side: number) => {
        let d = 0;
        while (d < 8) {
          const hit = at(p.x + rx * side * (d + 0.1), p.z + rz * side * (d + 0.1), axis.y - 0.15, axis.y + 0.15);
          if (!hit || !isRoad(hit.c)) break;
          d += 0.1;
        }
        return d;
      };
      // nejdál vlevo od osy, kam smí střed pruhu: od středu mezi směry, jinak od levé obruby
      let left: number | null = oneway ? null : -MIDDLE;
      if (oneway) {
        const gap = opposite(p);
        if (gap < Infinity) left = gap / 2 - MIDDLE;
      }
      const right = reach(1);
      return { right: right < SEAM ? null : right, left: left ?? reach(-1) - OUTER };
    });
    // medián pěti sousedů: spára v ploše nesmí vyrobit zúžení
    line.right = raw.map((r, i) => {
      if (r.right === null) return null;
      const near = raw.slice(Math.max(0, i - 2), i + 3).flatMap((q) => q.right === null ? [] : [q.right]).sort((a, b) => a - b);
      return near[near.length >> 1];
    });
    line.left = raw.map((r) => r.left);
    // posun se mezi vzorky prokládá: mez vzorku je nejpřísnější z obou sousedních úseků, po čtvrt metru až do konců
    tramLimit.set(line, line.right.map((_, i) => {
      const step = line.len / line.n, from = Math.max(0, (i - 1) * step), to = Math.min(line.len, (i + 1) * step);
      const count = Math.ceil((to - from) / 0.25);
      let limit = -Infinity;
      for (let k = 0; k <= count; k++) {
        const tram = tramAt(point(line, from + (to - from) * k / count), line.base[0]);
        // kde se dodávka s tramvají překrývala už dřív nebo popeláři nezbývá místo, jede se jako dřív (posun 0)
        if (tram !== null) limit = Math.max(limit, line.base[0] - tram < SHARED ? line.base[0] : Math.min(tram + TRAM + WASTE + TRAM_GAP, line.base[0]));
      }
      return limit;
    }));
    if (line.right.some((r) => r !== null && line.base[0] + VAN - r > TOLERATED)) affected.add(line.way);
  });

  for (const line of onBridge) {
    if (!affected.has(line.way)) continue;
    line.right.forEach((right, i) => {
      if (right === null) return;
      const offsets: number[] = [];
      line.base.forEach((base, k) => {
        const wanted = Math.min(base, k ? offsets[k - 1] - SPACING : right - OUTER);
        offsets.push(Math.min(base, Math.max(wanted, -line.left[i])));
      });
      // dva vozy vedle sebe se nesmí protnout: vnější pruh ustoupí k obrubě, i když kolo přejede čáru
      for (let k = offsets.length - 1; k > 0; k--) offsets[k - 1] = Math.min(line.base[k - 1], Math.max(offsets[k - 1], offsets[k] + MIN_SPACING));
      offsets[0] = Math.max(offsets[0], tramLimit.get(line)![i]);
      offsets.forEach((offset, k) => { line.shift[i][k] = offset - line.base[k]; });
    });
  }

  // náběh nesmí pruh posunout za mez od středu mezi směry ani na vyňatou silnici
  const floors = new Map<Line, number[][]>();
  const floor = (line: Line, i: number): number[] => {
    let all = floors.get(line);
    if (!all) floors.set(line, all = []);
    return all[i] ??= (() => {
      if (leftAlone(names[ways.name[line.way]] ?? '', ways.id[line.way])) return line.base.map(() => 0);
      const oneway = !lines.some((o) => o.e === line.e && o.forward !== line.forward);
      if (!oneway && ways.lanes[line.way] < 2) return line.base.map(() => 0);
      let limit = MIDDLE;
      if (oneway) {
        const gap = opposite(point(line, i * line.len / line.n));
        limit = gap < Infinity ? MIDDLE - gap / 2 : OUTER - ways.w[line.way] / 2;
      }
      // vnější pruh nesmí náběh zatlačit k tramvaji
      return line.base.map((base, k) => Math.min(0, Math.max(limit, k ? -Infinity : tramLimit.get(line)?.[i] ?? -Infinity) - base));
    })();
  };

  // náběh: posun (záporný) slábne o SLOPE na metr, i přes uzly do pokračující silnice
  const heading = (line: Line, s: number) => point(line, s).h;
  const straight = (a: Line, b: Line) => a.e !== b.e && Math.abs(angleDelta(heading(a, Math.max(0, a.len - 3)), heading(b, Math.min(3, b.len)))) < Math.PI / 4;
  const queue = lines.flatMap((line) => line.shift.flatMap((values, i) => values.some((v) => v < -0.01) ? [{ line, i }] : []));
  for (let head = 0; head < queue.length; head++) {
    const { line, i } = queue[head], step = line.len / line.n;
    const next: { line: Line; i: number; d: number }[] = [];
    if (i > 0) next.push({ line, i: i - 1, d: step });
    else for (const o of into.get(line.from) ?? []) if (straight(o, line)) next.push({ line: o, i: o.n, d: 0 });
    if (i < line.n) next.push({ line, i: i + 1, d: step });
    else for (const o of from.get(line.to) ?? []) if (straight(line, o)) next.push({ line: o, i: 0, d: 0 });
    for (const to of next) {
      let changed = false;
      to.line.shift[to.i].forEach((v, k) => {
        const w = line.shift[i][k];
        if (w === undefined || w + SLOPE * to.d >= v - 0.005) return;
        const next = Math.max(w + SLOPE * to.d, floor(to.line, to.i)[k]);
        if (next < v - 0.005) { to.line.shift[to.i][k] = next; changed = true; }
      });
      if (changed) queue.push({ line: to.line, i: to.i });
    }
  }

  // tentýž náběh opačně: kde pruh drží tramvaj, nesmí sousední vzorek uskočit o víc než SLOPE na metr
  const held = [...tramLimit].flatMap(([line, limits]) => limits.flatMap((limit, i) =>
    Number.isFinite(limit) && line.shift[i][0] <= limit - line.base[0] + 0.005 ? [{ line, i }] : []));
  for (let head = 0; head < held.length; head++) {
    const { line, i } = held[head], step = line.len / line.n;
    const next: { line: Line; i: number; d: number }[] = [];
    if (i > 0) next.push({ line, i: i - 1, d: step });
    else for (const o of into.get(line.from) ?? []) if (straight(o, line)) next.push({ line: o, i: o.n, d: 0 });
    if (i < line.n) next.push({ line, i: i + 1, d: step });
    else for (const o of from.get(line.to) ?? []) if (straight(line, o)) next.push({ line: o, i: 0, d: 0 });
    for (const to of next) {
      const v = line.shift[i][0] - SLOPE * to.d;
      if (to.line.shift[to.i][0] < v - 0.005) { to.line.shift[to.i][0] = v; held.push({ line: to.line, i: to.i }); }
    }
  }

  const round = (v: number) => Math.round(v * 10) / 10;
  const node = (i: number) => [round(nodes.x[i]), round(nodes.z[i])];
  const rows: RoadwayShift[] = lines.flatMap((line) => {
    const lanes = line.base.map((_, k) => line.shift.map((values) => Math.round(values[k] * 100) || 0));
    return lanes.some((values) => values.some((v) => v)) ? [{ way: ways.id[line.way], a: node(line.from), b: node(line.to), lanes }] : [];
  });
  rows.sort((p, q) => p.way - q.way || p.a[0] - q.a[0] || p.a[1] - q.a[1] || p.b[0] - q.b[0] || p.b[1] - q.b[1]);

  const report: WayReport[] = [...affected].map((way) => {
    const r: WayReport = { way: ways.id[way], name: names[ways.name[way]] ?? '', metres: 0, vanBefore: 0, vanCurb: -9, vanLine: -9, wasteCurb: -9, wasteLine: -9, tight: 0, minSpacing: 99 };
    for (const line of onBridge) {
      if (line.way !== way) continue;
      line.right.forEach((right, i) => {
        if (right === null) return;
        const step = i === 0 || i === line.n ? line.len / line.n / 2 : line.len / line.n;
        const offsets = line.base.map((base, k) => base + line.shift[i][k]);
        r.metres += step;
        r.vanBefore = Math.max(r.vanBefore, line.base[0] + VAN - right);
        r.vanCurb = Math.max(r.vanCurb, offsets[0] + VAN - right);
        r.wasteCurb = Math.max(r.wasteCurb, offsets[0] + WASTE - right);
        r.vanLine = Math.max(r.vanLine, offsets[0] + VAN - (right - 0.25));
        r.wasteLine = Math.max(r.wasteLine, offsets[0] + WASTE - (right - 0.25));
        for (let k = 1; k < offsets.length; k++) {
          const gap = offsets[k - 1] - offsets[k];
          r.minSpacing = Math.min(r.minSpacing, gap);
          if (gap < 2.5) r.tight += step;
        }
      });
    }
    return r;
  }).sort((a, b) => a.way - b.way);
  return { rows, report };
}

export const formatRoadwayShifts = (rows: readonly RoadwayShift[]) => `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`;
