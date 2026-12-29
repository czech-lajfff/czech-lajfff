import { ARCADE_CEILING } from '../../src/world/passageShape';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { ARCADE_CLEAR, ARCADE_H, ARCADE_SINK, ARCADE_T, ARCADE_WINDOW_HALF, arcadeBayBounds, arcadeBays, arcadeFloorAt, arcadeMaxFloor, arcadeOpenings, backRange, arcadeRearCuts, arcadeSink, arcadeWindowCut, arcadeWindowLeft, fitBuildingArcades } from '../../src/world/arcades';
import { bayCount, MIN_PORTAL_WALL, snapFacade, PARTER_H, STREET_FLAG, wallRuns } from '../../src/world/facade';
import { ringArea } from '../../src/core/util';
import { arcadeRearOpenings, buildTileQuadrants, buildingGrid, markArcades, markShopEdges, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { shopFrontsForRing } from '../../src/world/shopFrontPlan';
import { Collision } from '../../src/world/Collision';
import { containsBody } from '../../src/world/buildingContainment';
import { ultraVaults } from '../../src/world/ultra/arcadeVaults';
import type { BuildingInfo } from '../../src/world/Buildings';
import { isArcade } from '../../src/world/passageRoad';
import { decodeBase } from '../../src/data/worldCodec.mjs';

const heights = decodeTerrain(readFileSync('public/data/terrain.bin'));
const heightAt = (x: number, z: number) => sampleHeight(heights, x, z);
const WORST = [8655596, 85570, 31543533];
const GAP = 0.01;
const cityPassages = decodeBase(Uint8Array.from(readFileSync('public/data/world/base.bin')).buffer).passages
  .filter((r) => !isArcade(r)).map((r) => r.p);

function housesOf(file: string): PlacedBuilding[] {
  const tile = decodeTile(readFileSync('public/data/world/' + file));
  const placed = tile.buildings.map((rec) => {
    let base = Infinity;
    for (let k = 0; k < rec.p.length; k += 2) base = Math.min(base, heightAt(rec.p[k], rec.p[k + 1]));
    return { rec, base, top: base + rec.h, streetHeight: heightAt } as PlacedBuilding;
  });
  markShopEdges(placed, tile.pois, cityPassages, tile.roads, buildingGrid(placed));
  markArcades(placed, tile.roads);
  for (const b of placed) fitBuildingArcades(b);
  return placed;
}

function drawnRearOpenings(house: PlacedBuilding, s: NonNullable<PlacedBuilding['arcades']>[number]) {
  const L = s.t1 - s.t0;
  const runs = wallRuns(house.rec.p);
  const packed = house.shopPoints
    ? shopFrontsForRing(house.rec.p, runs, house.shopPoints, house.arcades ?? [], house.coveredPassages ?? [], house.shopFullRuns, house.passage?.opens[0]).backs.get(s)
    : undefined;
  const fl = L >= MIN_PORTAL_WALL ? (packed ?? snapFacade(L)) : 0;
  return arcadeRearOpenings(L, fl);
}

const arcaded = readdirSync('public/data/world').filter((f) => /^t_/.test(f))
  .flatMap((file) => housesOf(file).filter((b) => b.rec.t !== 'roof' && b.arcades?.length));
const lifted = arcaded.filter((b) => b.arcades!.some((s) => arcadeSink(b.rec.p, s, b.base, heightAt) > ARCADE_SINK));

describe('podloubí ve svahu', () => {
  it('dům s poklesem do 0,5 m nechá patu na info.base', () => {
    let same = 0, raised = 0;
    for (const b of arcaded) {
      for (const s of b.arcades!) {
        const sink = arcadeSink(b.rec.p, s, b.base, heightAt);
        const floor = arcadeFloorAt(b.rec.p, s, (s.t1 - s.t0) / 2, b.base, heightAt);
        if (sink <= ARCADE_SINK) { expect(floor).toBe(b.base); same++; }
        else raised++;
      }
    }
    expect(same).toBeGreaterThan(0);
    expect(raised).toBeGreaterThanOrEqual(3);
  });

  it('tři nejhorší domy mají světlost aspoň 2,6 m a průchozí osu', () => {
    const base = decodeBase(Uint8Array.from(readFileSync('public/data/world/base.bin')).buffer);
    const terrain = { bbox: { minX: -8000, minZ: -8000, maxX: 8000, maxZ: 8000 }, heightAt, water: { pool: () => 0, levels: [0] } };
    const passages = base.passages;
    const c = new Collision(terrain as never, { walls: [], deckAt: () => null } as never, passages.map((r) => r.p), passages.map((r) => r.w), passages.map((r) => isArcade(r)));
    const tile = decodeTile(readFileSync('public/data/world/t_-3_-1.bin'));
    const placed = housesOf('t_-3_-1.bin');
    c.addTile('t_-3_-1', placed as never, tile.roads);
    for (const id of WORST) {
      const b = placed.find((h) => h.rec.id === id)!;
      expect(b.arcades?.length, String(id)).toBeGreaterThan(0);
      const s = b.arcades![0];
      const floor = arcadeFloorAt(b.rec.p, s, (s.t1 - s.t0) / 2, b.base, heightAt);
      expect(floor).toBeGreaterThan(b.base + ARCADE_SINK);
      expect(ARCADE_H).toBeGreaterThanOrEqual(ARCADE_CLEAR);
      const n = b.rec.p.length / 2, j = (s.edge + 1) % n;
      const ax = b.rec.p[s.edge * 2], az = b.rec.p[s.edge * 2 + 1];
      const bx = b.rec.p[j * 2], bz = b.rec.p[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az) || 1, u = (s.t0 + s.t1) / 2;
      const x = ax + (bx - ax) * u / len, z = az + (bz - az) * u / len;
      let nx = (bz - az) / len, nz = -(bx - ax) / len;
      if (ringArea(b.rec.p) <= 0) { nx = -nx; nz = -nz; }
      const ix = x - nx * Math.min(1.4, s.depth * 0.5), iz = z - nz * Math.min(1.4, s.depth * 0.5);
      const y = heightAt(ix, iz);
      expect(c.resolve(ix, iz, 0.35, y).hit, String(id)).toBe(false);
      expect(containsBody({ info: b as unknown as BuildingInfo, bottom: b.base - 3 }, ix, iz, y + 0.45, heightAt), String(id)).toBe(false);
      expect(floor + ARCADE_H - y).toBeGreaterThanOrEqual(ARCADE_CLEAR);
      const vault = ultraVaults([{ ...(b as unknown as BuildingInfo), streetHeight: heightAt }]);
      expect(vault, String(id)).toBeTruthy();
      let top = -Infinity;
      const pos = vault!.geo.attributes.position;
      for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getY(i));
      expect(top, String(id)).toBeGreaterThan(b.base + ARCADE_H + 0.4);
      expect(top, String(id)).toBeLessThanOrEqual(arcadeMaxFloor(b.rec.p, s, b.base, heightAt) + ARCADE_H + 0.05);
    }
  });

  it('zadní stěna dosáhne až k šikmým bokům i za první a poslední řez výloh', () => {
    const extended = new Set<number>();
    for (const house of arcaded) {
      const p = house.rec.p, spans = house.arcades!;
      const { walls } = arcadeOpenings(p, spans);
      const geo = buildTileQuadrants([house], () => false, p[0], p[1]).find(Boolean)!;
      const { position, normal, index } = geo;
      for (const [k, s] of spans.entries()) {
        if (s.through) continue;
        const L = s.t1 - s.t0, [start, end] = backRange(L, walls[k]);
        if (start >= -0.02 && end <= L + 0.02) continue;
        extended.add(house.rec.id);
        const i = s.edge * 2, j = (i + 2) % p.length;
        const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], len = Math.hypot(dx, dz);
        const ex = dx / len, ez = dz / len, sign = Math.sign(ringArea(p));
        const ranges: [number, number][] = [];
        for (let t = 0; t < index.length; t += 3) {
          const ids = [index[t], index[t + 1], index[t + 2]];
          // Pouze svislý líc zadní stěny. Hrana stropu dosáhla k boku i při chybějícím doplňku.
          if (!ids.every((v) => {
            const x = position[v*3] - p[i], z = position[v*3+2] - p[i+1];
            return Math.abs((z * ex - x * ez) * sign - s.depth) < 0.002 &&
              (normal[v*3] * ez - normal[v*3+2] * ex) * sign > 0.99;
          })) continue;
          const us = ids.map((v) => (position[v*3] - p[i]) * ex + (position[v*3+2] - p[i+1]) * ez - s.t0);
          ranges.push([Math.min(...us), Math.max(...us)]);
        }
        let covered = start;
        for (const [a, b] of ranges.sort((a, b) => a[0] - b[0])) {
          if (a > covered + 0.002) break;
          covered = Math.max(covered, b);
        }
        expect(covered, String(house.rec.id)).toBeGreaterThanOrEqual(end - 0.002);
      }
    }
    expect(extended.has(2850988)).toBe(true);
  });

  it('každá příčná hrana mezi poli klenby má protilehlou hranu ve stejné výšce', () => {
    const gaps: string[] = [];
    let checked = 0;
    for (const house of arcaded) {
      const p = house.rec.p;
      const { position, normal, index, extra } = buildTileQuadrants([house], () => false, p[0], p[1]).find(Boolean)!;
      // Sdílené hrany jsou v sousedních trojúhelnících orientované opačně.
      const edges = new Map<string, number[]>();
      const seams: [number, number][] = [];
      const key = (v: number) => position.subarray(3 * v, 3 * v + 3).join(',');
      for (let t = 0; t < index.length; t += 3) {
        if (Math.abs(extra[index[t] * 4 + 1] - ARCADE_CEILING[1]) > 1e-5) continue;
        for (let k = 0; k < 3; k++) {
          const a = index[t + k], b = index[t + (k + 1) % 3];
          const start = key(a);
          if (!edges.has(start)) edges.set(start, []);
          edges.get(start)!.push(b);
          if (normal[3 * a + 1] === -1) seams.push([a, b]);
        }
      }
      // Při opačném sklonu se výplň dělí v průsečíku. Obě části musí ležet
      // na původní úsečce a dohromady ji pokrýt v opačném směru.
      const distance = (a: number, b: number) => Math.hypot(
        position[a * 3] - position[b * 3], position[a * 3 + 1] - position[b * 3 + 1], position[a * 3 + 2] - position[b * 3 + 2]);
      const paired = (a: number, b: number) => edges.get(key(b))?.some((mid) => {
        if (key(mid) === key(a)) return true;
        if (!edges.get(key(mid))?.some((end) => key(end) === key(a))) return false;
        const t = distance(b, mid) / distance(b, a);
        return t < 1 && [0, 1, 2].every((k) =>
          Math.abs(position[mid * 3 + k] - ((1 - t) * position[b * 3 + k] + t * position[a * 3 + k])) < 0.001);
      });
      for (const s of house.arcades!) {
        const i = 2 * s.edge, j = (i + 2) % p.length;
        const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], len = Math.hypot(dx, dz);
        const along = (v: number) => ((position[v * 3] - p[i]) * dx + (position[v * 3 + 2] - p[i + 1]) * dz) / len - s.t0;
        const depth = (v: number) => ((position[v * 3 + 2] - p[i + 1]) * dx - (position[v * 3] - p[i]) * dz) * Math.sign(ringArea(p)) / len;
        for (const [a, b] of seams) {
          const u = along(a);
          if (u < GAP || u > s.t1 - s.t0 - GAP || Math.abs(u - along(b)) > 0.001) continue;
          if (Math.abs(Math.min(depth(a), depth(b)) - ARCADE_T) > 0.001 || Math.max(depth(a), depth(b)) < s.depth - 0.001) continue;
          checked++;
          if (!paired(a, b)) gaps.push(house.rec.id + '/' + s.edge + '/' + u.toFixed(3));
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
    expect(gaps).toEqual([]);
  });

  it('u všech podloubí navazuje stěna s oblouky, strop a stěna patra do 1 cm', () => {
    expect(arcaded.length).toBeGreaterThanOrEqual(43);
    for (const house of arcaded) {
      const geo = buildTileQuadrants([house], () => false, house.rec.p[0], house.rec.p[1]).find(Boolean);
      expect(geo, String(house.rec.id)).toBeTruthy();
      const pos = geo!.position;
      for (const s of house.arcades ?? []) {
        const n = house.rec.p.length / 2, j = (s.edge + 1) % n;
        const ax = house.rec.p[s.edge * 2], az = house.rec.p[s.edge * 2 + 1];
        const bx = house.rec.p[j * 2], bz = house.rec.p[j * 2 + 1];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        const ex = (bx - ax) / len, ez = (bz - az) / len;
        let ox = ez, oz = -ex;
        if (ringArea(house.rec.p) <= 0) { ox = -ox; oz = -oz; }
        const L = s.t1 - s.t0, { centers } = arcadeBays(L), bounds = arcadeBayBounds(L);
        for (let bay = 0; bay < centers.length; bay++) {
          const crown = arcadeFloorAt(house.rec.p, s, centers[bay], house.base, heightAt) + ARCADE_H;
          const u0 = bounds[bay] - 0.02, u1 = bounds[bay + 1] + 0.02;
          let front = false, ceiling = false, rear = false, covered = bounds[bay];
          const edges: [number, number][] = [];
          const index = geo!.index;
          for (let t = 0; t < index.length; t += 3) {
            const ids = [index[t], index[t + 1], index[t + 2]];
            const ys = ids.map((id) => pos[id * 3 + 1]);
            const onFacade = ids.every((id) => {
              const x = pos[id * 3], z = pos[id * 3 + 2];
              return Math.abs(-((x - ax) * ox + (z - az) * oz)) < 0.03;
            });
            // Jedna rovná stěna může překlenout několik polí. Sleduj celou spodní hranu.
            if (!onFacade || Math.max(...ys) <= crown + GAP) continue;
            const us = ids.filter((_, k) => Math.abs(ys[k] - crown) <= GAP)
              .map((id) => (pos[id * 3] - ax) * ex + (pos[id * 3 + 2] - az) * ez - s.t0);
            if (us.length === 2) edges.push([Math.min(...us), Math.max(...us)]);
          }
          for (const [a, b] of edges.sort((a, b) => a[0] - b[0])) {
            if (a > covered + GAP) break;
            covered = Math.max(covered, b);
          }
          for (let i = 0; i < pos.length; i += 3) {
            const x = pos[i], y = pos[i + 1], z = pos[i + 2];
            const along = (x - ax) * ex + (z - az) * ez;
            const depth = -((x - ax) * ox + (z - az) * oz);
            const u = along - s.t0;
            if (u < u0 || u > u1 || Math.abs(y - crown) > GAP) continue;
            if (Math.abs(depth) < 0.08) front = true;
            if (depth > ARCADE_T - 0.05 && depth < s.depth + 0.05) ceiling = true;
            if (Math.abs(depth - s.depth) < 0.12) {
              const cuts = arcadeRearCuts(L, drawnRearOpenings(house, s));
              const seg = cuts.findIndex((cut, i) => i + 1 < cuts.length && u >= cut - 0.02 && u <= cuts[i + 1] + 0.02);
              const rearCrown = seg >= 0 ? arcadeFloorAt(house.rec.p, s, (cuts[seg] + cuts[seg + 1]) / 2, house.base, heightAt) + ARCADE_H : crown;
              if (Math.abs(y - rearCrown) <= GAP) rear = true;
            }
          }
          const label = `${house.rec.id} pole ${bay}`;
          expect(front, `${label}: stěna s oblouky`).toBe(true);
          expect(covered, `${label}: stěna patra`).toBeGreaterThanOrEqual(bounds[bay + 1] - GAP);
          expect(ceiling, `${label}: strop`).toBe(true);
          if (!s.through) expect(rear, `${label}: zadní stěna`).toBe(true);
        }
      }
    }
  });

  it('žádný otvor nekříží výškový krok a žádné okno nezůstane pod mezí', () => {
    expect(lifted.length).toBeGreaterThanOrEqual(17);
    for (const house of lifted) {
      for (const s of house.arcades ?? []) {
        if (arcadeSink(house.rec.p, s, house.base, heightAt) <= ARCADE_SINK) continue;
        const L = s.t1 - s.t0;
        const openings = drawnRearOpenings(house, s);
        const cuts = arcadeRearCuts(L, openings);
        for (const cut of cuts.slice(1, -1)) {
          for (const o of openings) {
            expect(cut <= o.u0 + 0.02 || cut >= o.u1 - 0.02, `${house.rec.id} krok ${cut.toFixed(2)} v otvoru`).toBe(true);
          }
        }
        const geo = buildTileQuadrants([house], () => false, house.rec.p[0], house.rec.p[1]).find(Boolean);
        expect(geo, String(house.rec.id)).toBeTruthy();
        const n = house.rec.p.length / 2, j = (s.edge + 1) % n;
        const ax = house.rec.p[s.edge * 2], az = house.rec.p[s.edge * 2 + 1];
        const bx = house.rec.p[j * 2], bz = house.rec.p[j * 2 + 1];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        const ex = (bx - ax) / len, ez = (bz - az) / len;
        let ox = ez, oz = -ex;
        if (ringArea(house.rec.p) <= 0) { ox = -ox; oz = -oz; }
        if (!s.through) {
          for (const o of openings) {
            const mid = (o.u0 + o.u1) / 2;
            const seg = cuts.findIndex((cut, i) => i + 1 < cuts.length && mid >= cut - 1e-3 && mid <= cuts[i + 1] + 1e-3);
            expect(seg, `${house.rec.id} otvor ${o.u0.toFixed(2)}`).toBeGreaterThanOrEqual(0);
            expect(cuts[seg], `${house.rec.id} otvor začíná před krokem`).toBeLessThanOrEqual(o.u0 + 0.02);
            expect(cuts[seg + 1], `${house.rec.id} otvor končí za krokem`).toBeGreaterThanOrEqual(o.u1 - 0.02);
          }
        }
        const { centers } = arcadeBays(L);
        for (const c of centers) {
          const crown = arcadeFloorAt(house.rec.p, s, c, house.base, heightAt) + ARCADE_H;
          let shaderEave = house.top - house.base;
          for (let i = 0; i < geo!.position.length; i += 3) {
            const x = geo!.position[i], y = geo!.position[i + 1], z = geo!.position[i + 2];
            const depth = -((x - ax) * ox + (z - az) * oz);
            if (Math.abs(depth) > 0.08 || y < crown - 0.05 || y > crown + 0.2) continue;
            const pack = geo!.extra[(i / 3) * 4 + 3];
            if (pack > 0) { shaderEave = pack - 800 * Math.floor(pack / 800); break; }
          }
          let shortLen = false, fullLen = false;
          for (let i = 0; i < geo!.position.length; i += 3) {
            const x = geo!.position[i], y = geo!.position[i + 1], z = geo!.position[i + 2];
            const u = (x - ax) * ex + (z - az) * ez - s.t0;
            const depth = -((x - ax) * ox + (z - az) * oz);
            if (Math.abs(depth) > 0.08 || u < 0 || y < crown - 0.02 || y > crown + 0.35) continue;
            const wallLen = geo!.extra[(i / 3) * 4 + 2];
            if (wallLen < 0.6) shortLen = true;
            else fullLen = true;
          }
          const cut = arcadeWindowCut(house.rec.p, s, house.base, heightAt, c - ARCADE_WINDOW_HALF, c + ARCADE_WINDOW_HALF);
          const cutWin = arcadeWindowLeft(cut - house.base, shaderEave);
          if (shortLen) expect(fullLen || cutWin.left < 0.9, `${house.rec.id} bosáž`).toBe(true);
        }
      }
    }
  });

  it('na koncích průčelí vedle oblouků zachová výšku ulice před dělením podle oken', () => {
    // Krajní hodnoty shaderu z ab2002dedf, v metrech nad patou domu.
    for (const [id, edge, start, end, r0, r1] of [
      [282227553, 0, 37.323, 39.219, 1.25, 1.25],
      [28835793, 10, 0, 4.162, 0.5, 0.5],
      [28835793, 10, 19.074, 23.925, 1, 1.25],
      [30323556, 13, 0, 4.193, 3.75, 2.75],
    ]) {
      const house = lifted.find((b) => b.rec.id === id)!;
      const p = house.rec.p, i = edge * 2, j = (i + 2) % p.length;
      const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], len = Math.hypot(dx, dz);
      const { position, extra, normal } = buildTileQuadrants([house], () => false, p[0], p[1]).find(Boolean)!;
      const ends = new Set<number>();
      for (let k = 0; k < position.length / 3; k++) {
        const y = position[3 * k + 1] - house.base, width = extra[4 * k + 2];
        if (width !== 0 && (y >= 0 || width <= 0.6)) continue;
        if (Math.abs(normal[3 * k] * dx + normal[3 * k + 2] * dz) > 1e-4 * len) continue;
        const x = position[3 * k] - p[i], z = position[3 * k + 2] - p[i + 1];
        const u = (x * dx + z * dz) / len;
        if (Math.abs(x * dz - z * dx) > GAP * len || u < start - GAP || u > end + GAP) continue;
        const rise = Math.floor(-extra[4 * k + 3] / STREET_FLAG) / 4;
        const expected = r0 + (r1 - r0) * (u - start) / (end - start);
        if (width === 0) {
          if (u > start + GAP && u < end - GAP) expect(y, `${id} omítka v přízemí`).toBeGreaterThanOrEqual(PARTER_H + rise - GAP);
          continue;
        }
        if (Math.abs(u - start) < GAP) ends.add(start);
        if (Math.abs(u - end) < GAP) ends.add(end);
        expect(Math.abs(rise - expected), `${id} v ${u} m`).toBeLessThan(0.126);
      }
      expect(ends.size, String(id)).toBe(2);
    }
  });

  it('u pilíře vynechá celé neúplné okno, zachová sousední otvor a sjednotí patro', () => {
    for (const [id, edge, clipped, intact] of [
      [282227553, 0, 37.7, 0],
      [28835793, 10, 4.05, 1.5],
      [30323556, 13, 4.1, 1.5],
    ]) {
      const house = lifted.find((b) => b.rec.id === id)!;
      const p = house.rec.p, i = edge * 2, j = (i + 2) % p.length;
      const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], len = Math.hypot(dx, dz);
      const { position, extra, index } = buildTileQuadrants([house], () => false, p[0], p[1]).find(Boolean)!;
      // Souřadnice na skutečných trojúhelnících průčelí, mimo vysazené parapety.
      const surface = (u: number, y: number) => {
        for (let k = 0; k < index.length; k += 3) {
          const ids = [index[k], index[k + 1], index[k + 2]];
          if (ids.some((v) => Math.abs((position[v*3] - p[i]) * dz - (position[v*3+2] - p[i+1]) * dx) > GAP * len)) continue;
          const us = ids.map((v) => extra[v*4]), ys = ids.map((v) => position[v*3+1] - house.base);
          if (Math.min(...us) < u && Math.max(...us) > u && Math.min(...ys) < y && Math.max(...ys) > y)
            return { width: extra[ids[0]*4+2], street: ids.some((v) => extra[v*4+3] < 0) };
        }
        throw new Error(`${id} chybí stěna v ${u}, ${y}`);
      };
      const rise = id === 282227553 ? 1.25 : id === 28835793 ? 0.5 : 2.75;
      for (const h of [1.1, 2, 2.82]) expect(surface(clipped, rise + h).width, String(id)).toBeLessThan(0.6);
      if (intact) expect(surface(intact, rise + 2).width, String(id)).toBeGreaterThan(2);
      if (id === 28835793) {
        expect(surface(19.45, 3).width).toBeGreaterThan(2); // dveře
        for (const u of [18.95, 19.45, 19.98]) expect(surface(u, 4.72).street).toBe(false);
      }
      if (id === 30323556) {
        // Vlevo od pilíře nemá šířka nástavce měnit sklon soklu.
        const end = 1.5 * snapFacade(len) / bayCount(len) - ARCADE_WINDOW_HALF;
        const foot = Array.from({ length: position.length / 3 }, (_, v) => v).find((v) =>
          Math.abs(extra[4*v] - end) < GAP && position[3*v+1] < house.base && extra[4*v+3] < 0);
        expect(foot).toBeDefined();
        expect(Math.floor(-extra[4*foot!+3] / STREET_FLAG) / 4).toBe(2.75);
        const axis = 2.5 * snapFacade(len) / bayCount(len);
        for (const side of [-1, 1]) expect(surface(axis + side * 0.96, 6.25).width).toBeLessThan(0.6);
      }
    }
  });

  it('spodní hrana okna nad podloubím je po celé šířce stejně vysoko', () => {
    for (const house of lifted) {
      const geo = buildTileQuadrants([house], () => false, house.rec.p[0], house.rec.p[1]).find(Boolean);
      expect(geo, String(house.rec.id)).toBeTruthy();
      for (const s of house.arcades ?? []) {
        if (arcadeSink(house.rec.p, s, house.base, heightAt) <= ARCADE_SINK) continue;
        const n = house.rec.p.length / 2, j = (s.edge + 1) % n;
        const ax = house.rec.p[s.edge * 2], az = house.rec.p[s.edge * 2 + 1];
        const bx = house.rec.p[j * 2], bz = house.rec.p[j * 2 + 1];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        const ex = (bx - ax) / len, ez = (bz - az) / len;
        let ox = ez, oz = -ex;
        if (ringArea(house.rec.p) <= 0) { ox = -ox; oz = -oz; }
        const run = wallRuns(house.rec.p);
        const runLen = run.len[s.edge], u0 = run.start[s.edge];
        const count = bayCount(runLen), bay = snapFacade(runLen) / count;
        let shaderEave = house.top - house.base;
        for (let i = 0; i < geo!.position.length; i += 3) {
          const x = geo!.position[i], z = geo!.position[i + 2];
          const depth = -((x - ax) * ox + (z - az) * oz);
          const pack = geo!.extra[(i / 3) * 4 + 3];
          if (Math.abs(depth) < 0.03 && pack > 0 && pack < 800) { shaderEave = pack; break; }
          if (Math.abs(depth) < 0.03 && pack >= 800) { shaderEave = pack - 800 * Math.floor(pack / 800); break; }
        }
        for (let axis = 0; axis < count; axis++) {
          const cu = u0 + (axis + 0.5) * bay;
          const a = Math.max(0, cu - u0 - ARCADE_WINDOW_HALF), b = Math.min(len, cu - u0 + ARCADE_WINDOW_HALF);
          if (b < s.t0 || a > s.t1) continue;
          const cut = arcadeWindowCut(house.rec.p, s, house.base, heightAt, a, b);
          const left = arcadeWindowLeft(cut - house.base, shaderEave);
          const bottoms: number[] = [];
          let sill0 = Infinity, sill1 = -Infinity, plain = false, glazed = false;
          for (let i = 0; i < geo!.position.length; i += 3) {
            const x = geo!.position[i], y = geo!.position[i + 1], z = geo!.position[i + 2];
            const along = (x - ax) * ex + (z - az) * ez;
            const depth = -((x - ax) * ox + (z - az) * oz);
            const wallLen = geo!.extra[(i / 3) * 4 + 2];
            if (left.left < 0.9) {
              if (along < a + 0.03 || along > b - 0.03) continue;
              if (Math.abs(depth) < 0.03 && y > cut - 0.02 && y < house.base + left.rowTop - 0.02) {
                if (wallLen < 0.5) plain = true;
                else if (wallLen > 2) glazed = true;
              }
              continue;
            }
            if (along < a - 0.01 || along > b + 0.01) continue;
            // Horní hrana přízemního pásu vedle oblouku je jiný otvor než okno patra.
            const code = geo!.extra[(i / 3) * 4 + 3];
            if (code < 0 && y <= house.base + PARTER_H + Math.floor(-code / STREET_FLAG) / 4 + GAP) continue;
            if (Math.abs(depth) < 0.03 && wallLen > 2 && y > cut - 0.4 && y < cut + 0.05 && (along > a + 0.02 && along < b - 0.02 || Math.abs(y - cut) <= 0.01)) bottoms.push(y);
            if (Math.abs(depth) > 0.04 && Math.abs(depth) < 0.12 && wallLen < 0.5 && y > cut - 0.16 && y < cut + 0.02) {
              sill0 = Math.min(sill0, along);
              sill1 = Math.max(sill1, along);
            }
          }
          if (left.left < 0.9) {
            expect(plain, `${house.rec.id} vynechané okno`).toBe(true);
            expect(glazed, `${house.rec.id} zbytek okna`).toBe(false);
            continue;
          }
          expect(bottoms.length, `${house.rec.id} okno ${cu.toFixed(2)}`).toBeGreaterThan(0);
          const glass = arcadeWindowLeft(Math.max(...bottoms) - house.base, shaderEave);
          expect(glass.left, `${house.rec.id} sklo`).toBeGreaterThanOrEqual(0.9 - 1e-5);
          for (const y of bottoms) expect(y, `${house.rec.id} okno pod řezem`).toBeGreaterThanOrEqual(cut - 0.01);
          expect(Math.min(...bottoms), `${house.rec.id} řez`).toBeLessThanOrEqual(cut + 0.01);
          expect(sill1 - sill0, `${house.rec.id} parapet ${cu.toFixed(2)}`).toBeGreaterThan(b - a - 0.05);
        }
      }
    }
  });
});
