import { decodeBase, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { curveBridgeRail } from '../../src/roads/trackCurve';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import stored from '../../src/roads/roadwayShifts.json';
import { roadwayShift, type RoadwayShift } from '../../src/roads/roadwayShifts';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { angleDelta, laneOffset, lanesPerDirection } from '../../src/roads/trafficLogic';
import { EDGE } from '../../src/data/roadCodec.mjs';
import { computeRoadwayShifts } from '../../tools/lib/roadway-shifts';
import { readRoads } from '../../tools/lib/road-files.mjs';

const graph = new RoadGraph(readRoads('public/data/roads.bin'));

describe('posuny pruhů na mostech', () => {
  it('uložený soubor odpovídá mostům a silnicím (jinak npx vite-node tools/build-roadway-shifts.ts)', () => {
    const { rows } = computeRoadwayShifts();
    const name = (r: RoadwayShift) => `${r.way} ${r.a} → ${r.b}`;
    expect((stored as RoadwayShift[]).map(name)).toEqual(rows.map(name));
    for (const [i, row] of rows.entries()) {
      const old = (stored as RoadwayShift[])[i];
      expect(old.lanes.map((l) => l.length), name(row)).toEqual(row.lanes.map((l) => l.length));
      // o desítku cm se měření okraje může lišit mezi verzemi Node
      row.lanes.forEach((lane, k) => lane.forEach((v, j) => expect(Math.abs(old.lanes[k][j] - v), name(row)).toBeLessThanOrEqual(11)));
    }
  }, 120_000);

  it('posun navazuje mezi hranami bez skoku do strany', () => {
    const { edges } = graph.d;
    let checked = 0;
    for (let e = 0; e < edges.way.length; e++) for (const forward of [true, false]) {
      const len = edges.len[e];
      if (!roadwayShift(graph.d, e, forward, 0, len) && !roadwayShift(graph.d, e, forward, 0, 0) && !roadwayShift(graph.d, e, forward, 0, len / 2)) continue;
      checked++;
      // uvnitř hrany nejvýš 0,15 m posunu na metr
      for (let rem = 1; rem <= len; rem++) expect(Math.abs(roadwayShift(graph.d, e, forward, 0, rem) - roadwayShift(graph.d, e, forward, 0, rem - 1))).toBeLessThan(0.15);
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('posun nedělá skok ani v uzlu mezi hranami', () => {
    const { edges } = graph.d, point = { x: 0, z: 0, h: 0 };
    const heading = (e: number, forward: boolean, s: number) => {
      graph.pointAt(e, forward ? s : edges.len[e] - s, point);
      return forward ? point.h : point.h + Math.PI;
    };
    const out = new Map<number, { e: number; forward: boolean }[]>();
    for (let e = 0; e < edges.way.length; e++) for (const forward of [true, false]) {
      if (!(edges.flags[e] & (forward ? EDGE.CAR_F : EDGE.CAR_B))) continue;
      const from = forward ? edges.a[e] : edges.b[e];
      (out.get(from) ?? out.set(from, []).get(from)!).push({ e, forward });
    }
    const jumps: string[] = [];
    for (let e = 0; e < edges.way.length; e++) for (const forward of [true, false]) {
      if (!(edges.flags[e] & (forward ? EDGE.CAR_F : EDGE.CAR_B))) continue;
      for (const next of out.get(forward ? edges.b[e] : edges.a[e]) ?? []) {
        if (next.e === e || Math.abs(angleDelta(heading(e, forward, Math.max(0, edges.len[e] - 3)), heading(next.e, next.forward, Math.min(3, edges.len[next.e])))) >= Math.PI / 4) continue;
        const a = roadwayShift(graph.d, e, forward, 0, 0), b = roadwayShift(graph.d, next.e, next.forward, 0, edges.len[next.e]);
        if (Math.abs(a - b) > 0.3) jumps.push(`${graph.d.ways.id[edges.way[e]]} → ${graph.d.ways.id[edges.way[next.e]]}: ${a} / ${b}`);
      }
    }
    expect(jumps).toEqual([]);
  });

  it('vyňaté silnice zůstávají a pruh se neposune za mez od středu mezi směry', () => {
    const { edges, ways, names } = graph.d, point = { x: 0, z: 0, h: 0 };
    const at = (e: number, forward: boolean, s: number) => {
      graph.pointAt(e, forward ? s : edges.len[e] - s, point);
      return { x: point.x, z: point.z, h: forward ? point.h : point.h + Math.PI };
    };
    const used = new Set((stored as RoadwayShift[]).map((r) => r.way));
    const car = EDGE.CAR_F | EDGE.CAR_B, cars = Array.from(edges.way.keys()).filter((e) => edges.flags[e] & car);
    const shifted = cars.flatMap((e) => [true, false].map((forward) => ({ e, forward })))
      .filter(({ e, forward }) => [0, 0.5, 1].some((t) => roadwayShift(graph.d, e, forward, 0, t * edges.len[e]) < -0.01));
    const close: string[] = [];
    for (const { e, forward } of shifted) {
      const w = edges.way[e], name = names[ways.name[w]] ?? '';
      expect(['Barrandovský most', 'Jižní spojka']).not.toContain(name);
      // lávka na Veslařský ostrov, Nad Kolčavkou a Valčíkova jsou úzké už v datech
      expect([25192240, 21494322, 23018290]).not.toContain(ways.id[w]);
      expect(used.has(ways.id[w])).toBe(true);
      const oneway = (edges.flags[e] & car) !== car, mid = at(e, forward, edges.len[e] / 2);
      const around = cars.filter((o) => Math.hypot(graph.d.nodes.x[edges.a[o]] - mid.x, graph.d.nodes.z[edges.a[o]] - mid.z) < 400);
      for (let s = 0; s <= edges.len[e]; s += 4) {
        const p = at(e, forward, s), shift = roadwayShift(graph.d, e, forward, 0, edges.len[e] - s);
        if (shift > -0.05) continue;
        const offset = laneOffset(ways.w[w], ways.lanes[w], oneway, 0) + shift;
        let limit = 1.25;
        if (oneway) {
          let gap = Infinity;
          for (const o of around) {
            const both = (edges.flags[o] & car) === car;
            for (const f of both ? [true, false] : [!!(edges.flags[o] & EDGE.CAR_F)]) {
              for (let t = 0; t <= edges.len[o]; t += 2) {
                const q = at(o, f, t);
                if (Math.abs(angleDelta(q.h, p.h)) < 2.6) continue;
                const across = (q.x - p.x) * Math.cos(p.h) - (q.z - p.z) * Math.sin(p.h);
                if (across > 2 && across < 16 && Math.abs((q.x - p.x) * Math.sin(p.h) + (q.z - p.z) * Math.cos(p.h)) < 2) gap = Math.min(gap, across);
              }
            }
          }
          if (gap === Infinity) continue;
          limit = 1.25 - gap / 2;
        }
        if (offset < limit - (oneway ? 0.05 : 0.01)) close.push(`${ways.id[w]} ${name} s=${s}: střed pruhu ${offset.toFixed(2)}, mez ${limit.toFixed(2)}`);
      }
    }
    expect(close).toEqual([]);
  }, 60_000);

  it('vedlejší pruhy zůstanou aspoň 2,2 m od sebe', () => {
    const { edges, ways } = graph.d;
    for (let e = 0; e < edges.way.length; e++) {
      const w = edges.way[e], oneway = (edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== (EDGE.CAR_F | EDGE.CAR_B);
      const lanes = lanesPerDirection(ways.lanes[w], oneway);
      if (lanes < 2) continue;
      for (const forward of [true, false]) for (let rem = 0; rem <= edges.len[e]; rem += 4) {
        if (!roadwayShift(graph.d, e, forward, 0, rem)) continue;
        for (let k = 1; k < lanes; k++) {
          const at = (lane: number) => laneOffset(ways.w[w], ways.lanes[w], oneway, lane) + roadwayShift(graph.d, e, forward, lane, rem);
          expect(at(k - 1) - at(k), `${ways.id[w]} rem ${rem}`).toBeGreaterThan(2.15);
        }
      }
    }
  });

  it('posun nezhorší odstup od tramvaje, ani na krátkých hranách a mezi vzorky', () => {
    const { edges, ways } = graph.d, point = { x: 0, z: 0, h: 0 };
    const rails = decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin'))).bridgeRails.flatMap((rail) => {
      const p = curveBridgeRail(rail).p;
      return Array.from({ length: p.length / 2 - 1 }, (_, i) => [p[2 * i], p[2 * i + 1], p[2 * i + 2], p[2 * i + 3]]);
    });
    const shifted = new Set((stored as RoadwayShift[]).map((row) => row.way));
    let checked = 0;
    const bad: string[] = [];
    for (let e = 0; e < edges.way.length; e++) {
      const w = edges.way[e];
      if (!shifted.has(ways.id[w])) continue;
      const oneway = (edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== (EDGE.CAR_F | EDGE.CAR_B);
      for (const forward of [true, false]) {
        if (!(edges.flags[e] & (forward ? EDGE.CAR_F : EDGE.CAR_B))) continue;
        for (let s = 0; s <= edges.len[e]; s += 0.25) {
          const shift = roadwayShift(graph.d, e, forward, 0, forward ? edges.len[e] - s : s);
          if (!shift) continue;
          graph.pointAt(e, s, point);
          const h = forward ? point.h : point.h + Math.PI, lane = laneOffset(ways.w[w], ways.lanes[w], oneway, 0);
          const distance = (lat: number) => {
            const x = point.x - Math.cos(h) * lat, z = point.z + Math.sin(h) * lat;
            let best = Infinity;
            for (const [ax, az, bx, bz] of rails) {
              if (Math.abs(ax - x) > 60 || Math.abs(az - z) > 60) continue;
              const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
              if (len < 1e-3 || Math.abs((dx * Math.sin(h) + dz * Math.cos(h)) / len) < 0.84) continue;
              const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (len * len)));
              best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
            }
            return best;
          };
          const before = distance(lane), after = distance(lane + shift);
          // dodávce (půlka 0,96 m) zůstane 20 cm, popelář (1,25 m) se nedotkne, ledaže už dřív
          for (const [half, need] of [[0.96, 0.2], [1.25, 0]]) {
            const gap = after - half - 1.25;
            if (gap < Math.min(before - half - 1.25, need) - 0.01) bad.push(`${ways.id[w]} e${e} s ${s}: ${gap.toFixed(2)}`);
          }
          checked++;
        }
      }
    }
    expect(bad).toEqual([]);
    expect(checked).toBeGreaterThan(1000);
  });

  it('na Čechově mostě jede dodávka před krajní čárou', () => {
    const { edges, ways } = graph.d;
    const way = Array.from(ways.id).indexOf(1328077842);
    const e = Array.from(edges.way).indexOf(way);
    const shift = roadwayShift(graph.d, e, true, 0, edges.len[e] / 2);
    // vnější pruh 1,8 m od osy, vozovka tu končí asi 1,6 m od osy; dál k ose nesmí tramvaj
    expect(shift).toBeLessThan(-1);
    expect(shift).toBeGreaterThan(-2);
  });

  it('beze změny mimo tabulku a na Barrandovském mostě a Jižní spojce', () => {
    const ids = new Set((stored as RoadwayShift[]).map((r) => r.way));
    for (const id of [73227632, 25923937, 25192240, 21494322, 23018290]) expect(ids.has(id)).toBe(false);
    expect(readFileSync('src/roads/roadwayShifts.json', 'utf8').length).toBeLessThan(20_000);
  });
});
