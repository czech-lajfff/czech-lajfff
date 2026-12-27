import { readFileSync } from 'node:fs';
import { Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { stefanikAxis } from '../../src/world/stefanikProfile';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { bridgeUnderdeckProfile, spanIntervals } from '../../src/world/bridgeUnderdeck';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const world = decodeBase(read('world/base.bin'));
const heightData = decodeTerrain(read('terrain.bin'));
const terrain = new Terrain(heightData, world.bbox,
  new RiverMask(world.water, readRiver(), world.bbox), 1);
const bridges = new Bridges(world, terrain);
const collision = new Collision(terrain, bridges);
const ray = new Raycaster();
const names = [
  'Hlávkův most', 'Štefánikův most', 'Čechův most', 'Mánesův most',
  'most Legií', 'Jiráskův most', 'Palackého most',
];

type Axis = { ox: number; oz: number; ux: number; uz: number; min: number; max: number;
  at(station: number, offset?: number): [number, number]; };

function axisFor(name: string): Axis {
  if (name === 'Štefánikův most') {
    // Měřená osa mezi chodníky. Nejdelší směrový pás OSM vede 6 m vedle ní.
    const [ox, oz] = stefanikAxis.point(0, 0), [x, z] = stefanikAxis.point(1, 0);
    return { ox, oz, ux: x - ox, uz: z - oz, min: 46.72, max: 242.8, at: (s, u = 0) => stefanikAxis.point(s, -u) };
  }
  const lines = bridges.named.filter((line) => line.name === name);
  let best: { ax: number; az: number; bx: number; bz: number; length: number } | null = null;
  for (const line of lines) for (let i = 0; i + 3 < line.pts.length; i += 2) {
    const ax = line.pts[i], az = line.pts[i + 1], bx = line.pts[i + 2], bz = line.pts[i + 3];
    const length = Math.hypot(bx - ax, bz - az);
    if (length > (best?.length ?? 0) && terrain.isWater((ax + bx) / 2, (az + bz) / 2)) best = { ax, az, bx, bz, length };
  }
  expect(best, `Most ${name} nemá vodní úsek osy`).not.toBeNull();
  const { ax, az, bx, bz, length } = best!;
  const ux = (bx - ax) / length, uz = (bz - az) / length;
  let min = Infinity, max = -Infinity;
  for (const line of lines) for (let i = 0; i + 1 < line.pts.length; i += 2) {
    const s = (line.pts[i] - ax) * ux + (line.pts[i + 1] - az) * uz;
    min = Math.min(min, s); max = Math.max(max, s);
  }
  return {
    ox: ax, oz: az, ux, uz, min, max,
    at: (station, offset = 0) => [ax + ux * station + uz * offset, az + uz * station - ux * offset],
  };
}

function expectUnderside(name: string, x: number, z: number) {
  if (!terrain.isWater(x, z)) return false;
  const deck = bridges.deckAt(x, z);
  if (deck === null) return false;
  const level = terrain.waterLevelAt(x, z);
  bridges.updateVisibility(new Vector3(x, deck + 2, z));
  ray.set(new Vector3(x, level + 0.15, z), new Vector3(0, 1, 0));
  ray.far = deck - level + 2;
  const hit = ray.intersectObject(bridges.group, true).find(({ point }) => point.y > level + 0.25 && point.y < deck - 0.05);
  expect(hit, `${name}: svislý paprsek minul podhled v (${x.toFixed(2)}, ${z.toFixed(2)})`).toBeDefined();
  return true;
}

describe('uzavřený podhled sedmi pražských mostů', () => {
  it('uzavře říční pole od středu po oba okraje a také řezy ve zlomech polí', () => {
    let checked = 0;
    for (const name of names) {
      const lines = bridges.named.filter((line) => line.name === name);
      expect(lines.length, `Chybí trasa mostu ${name}`).toBeGreaterThan(0);
      const halfWidth = (bridgeUnderdeckProfile(name)?.deckWidth ?? Math.max(...lines.map((line) => line.hw * 2))) / 2;
      for (const line of lines) {
        for (let i = 1; i < line.pts.length / 2; i++) {
          const ax = line.pts[(i - 1) * 2], az = line.pts[(i - 1) * 2 + 1];
          const bx = line.pts[i * 2], bz = line.pts[i * 2 + 1];
          const length = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(length / 12));
          for (let j = 0; j <= n; j++) {
            const t = j / n, cx = ax + (bx - ax) * t, cz = az + (bz - az) * t;
            for (const offset of [-0.4 * Math.min(line.hw, halfWidth), 0, 0.4 * Math.min(line.hw, halfWidth)]) {
              const x = cx + (bz - az) / (length || 1) * offset;
              const z = cz - (bx - ax) / (length || 1) * offset;
              if (expectUnderside(name, x, z)) checked++;
            }
          }
        }
      }
      // Každý profilový lom je současně hranou pole; vzorky po celé šířce nesmějí propustit paprsek.
      const profile = bridgeUnderdeckProfile(name)!;
      if (profile.spans) {
        const axis = axisFor(name), length = Math.min(profile.bridgeLength ?? axis.max - axis.min, axis.max - axis.min);
        const start = axis.min + ((axis.max - axis.min) - length) / 2;
        for (const [a, b] of spanIntervals(length, profile.spans)) for (const station of [a, b]) {
          for (const offset of [-0.95 * profile.deckWidth! / 2, 0, 0.95 * profile.deckWidth! / 2]) {
            const [x, z] = axis.at(start + station, offset);
            if (expectUnderside(name, x, z)) checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('ponechá čistou výšku nad jižní ulicí a plavebním polem Štefánikova mostu', () => {
    const supports = bridges.supportAudit.filter(q => q.bridge === 'Štefánikův most' && q.source === 'profile');
    expect(supports).toHaveLength(2);
    for (const [i, pier] of supports.entries()) {
      expect(stefanikAxis.station(pier.x, pier.z)).toBeCloseTo([108.77, 175.435][i], 2);
      expect(stefanikAxis.lateral(pier.x, pier.z)).toBeCloseTo(0, 2);
    }
    const check = (s: number, u: number, water: boolean) => {
      const [x, z] = stefanikAxis.point(s, u);
      const y = water ? terrain.waterLevelAt(x, z) : terrain.heightAt(x, z);
      bridges.updateVisibility(new Vector3(x, y + 2, z));
      ray.set(new Vector3(x, y, z), new Vector3(0, 1, 0));
      ray.far = 12;
      const hit = ray.intersectObject(bridges.group, true)[0];
      expect(hit?.distance).toBeGreaterThan(water ? 8 : 3.9);
    };
    for (let i = -48; i <= 48; i++) {
      const u = i / 4;
      check(28.7 - 0.115 * u, u, false);
      check(147.83 - (u - 1.82) * (u < 1.82 ? 0.011 : 0.036), u, true);
    }
  });

  it('ponechá oblouky Štefánikova mostu viditelné i z řeky ze vzdálenosti 146 m', () => {
    bridges.updateVisibility(new Vector3(260, 3.8, -732));
    for (const s of [54, 119, 232]) {
      const [x, z] = stefanikAxis.point(s, 0);
      ray.set(new Vector3(x, 0, z), new Vector3(0, 1, 0));
      ray.far = 12;
      const hit = ray.intersectObject(bridges.group, true)[0];
      expect(hit?.distance).toBeLessThan(bridges.deckAt(x, z)! - 2.5);
    }
  });

  // Palackého most má zaměřené pilíře a vlastní test palackehoBridge.test.ts.
  it('v říčních polích Jiráskova a Štefánikova má pouze podpěry profilu', () => {
    for (const name of ['Jiráskův most', 'Štefánikův most']) {
      const profile = bridgeUnderdeckProfile(name)!;
      const axis = axisFor(name), range = axis.max - axis.min;
      const length = Math.min(profile.bridgeLength ?? range, range);
      const start = axis.min + (range - length) / 2;
      const spans = profile.spans ?? Array.from({ length: profile.spanCount }, () => length / profile.spanCount);
      const intervals = spanIntervals(length, spans);
      const supports = bridges.supportAudit.filter((support) => support.bridge === name && support.source === 'profile');
      expect(supports, `${name}: počet podpěr z profilu`).toHaveLength(intervals.length - 1);

      for (const support of supports) {
        expect(support.halfWidth).toBeLessThanOrEqual((profile.deckWidth ?? 25) / 2 + 1e-6);
        const soffitSamples = [-0.95, -0.68, -0.35, 0, 0.35, 0.68, 0.95].flatMap((part) => {
          const [x, z] = axis.at((support.x - axis.ox) * axis.ux + (support.z - axis.oz) * axis.uz,
            part * (profile.deckWidth ?? 25) / 2);
          const deck = bridges.deckAt(x, z);
          return deck === null ? [] : [deck - 1.4];
        });
        expect(soffitSamples.length, `${name}: chybí podhled nad podpěrou`).toBeGreaterThan(0);
        expect(support.top, `${name}: vrchol podpěry nad spodkem desky`).toBeLessThanOrEqual(Math.min(...soffitSamples) + 1e-3);
        if (terrain.isWater(support.x, support.z)) {
          const station = (support.x - axis.ox) * axis.ux + (support.z - axis.oz) * axis.uz;
          const supportOffset = (support.x - axis.ox) * axis.uz - (support.z - axis.oz) * axis.ux;
          const side = axis.at(station, Math.sign(supportOffset || 1) * (support.halfWidth - 0.25));
          const wallDistances = bridges.navigationWalls.map((wall) => {
            const dx = wall.bx - wall.ax, dz = wall.bz - wall.az;
            const raw = ((side[0] - wall.ax) * dx + (side[1] - wall.az) * dz) / (dx * dx + dz * dz || 1);
            const t = Math.max(0, Math.min(1, raw));
            return Math.hypot(side[0] - wall.ax - t * dx, side[1] - wall.az - t * dz);
          });
          expect(collision.hitsBridgeNavigation(...side, 0.5, terrain.waterLevelAt(support.x, support.z), 1),
            `${name}: vykreslená podpěra nemá navazující kolizi; ${JSON.stringify({ support, side, nearest: Math.min(...wallDistances) })}`).toBe(true);
        }
      }

      const generic = bridges.supportAudit.filter((support) => {
        if (support.source !== 'generic' || !terrain.isWater(support.x, support.z)) return false;
        const dx = support.x - axis.ox, dz = support.z - axis.oz;
        const station = dx * axis.ux + dz * axis.uz, offset = dx * axis.uz - dz * axis.ux;
        return station >= start && station <= start + length && Math.abs(offset) <= (profile.deckWidth ?? 25) / 2 + 12;
      });
      expect(generic, `${name}: zůstala obecná nebo souběžná podpěra`).toEqual([]);

      intervals.forEach(([a, b]) => {
        const [x, z] = axis.at(start + (a + b) / 2), level = terrain.waterLevelAt(x, z);
        if (terrain.isWater(x, z)) expect(collision.hitsBridgeNavigation(x, z, 1.8, level, 3.4),
          `${name}: podpěra zasahuje do středu říčního pole`).toBe(false);
      });
    }
  });
});

it('parapety Karlova mostu zastaví pohyb uprostřed každého dílu', () => {
  const gaps = [];
  expect(bridges.deckGuards.length).toBeGreaterThan(100);
  for (const edge of bridges.deckGuards) {
    const x = (edge.ax + edge.bx) / 2, z = (edge.az + edge.bz) / 2;
    const y = (edge.top + (edge.topB ?? edge.top)) / 2 - 0.6;
    if (!collision.resolve(x, z, 0.35, y).hit) gaps.push([x, z]);
  }
  expect(gaps).toEqual([]);
});

it('kamenný parapet za Staroměstskou věží zastaví i skok, pod mostem nechá volno', () => {
  for (const sign of [-1, 1]) {
    const x = -565, z = 144, y = bridges.deckAt(x, z)!;
    expect(collision.rayDistance(x, z, x, z + sign * 7, y + 0.8)).toBeCloseTo(7);
    expect(collision.rayDistance3d(x, y + 1.55, z, x, y + 0.65, z + sign * 7)).toBeNull();
    for (const [radius, rise] of [[0.35, 0], [0.35, 0.7], [0.4, 0.3], [0.45, 0.3], [1.3, 0.1]]) {
      let stopped = false;
      for (let i = 1; i <= 65; i++) {
        const step = collision.resolve(x, z + sign * i / 10, radius, y + rise);
        if (!step.hit) continue;
        expect(Math.abs(step.z - z)).toBeGreaterThan(3);
        expect(Math.abs(step.z - z)).toBeLessThan(5);
        expect(collision.resolve(x, step.z, radius, y - 4, 1.5).hit).toBe(false);
        stopped = true;
        break;
      }
      expect(stopped).toBe(true);
    }
  }
});

it('mezi parapety zůstává volný výstup ze schodiště na Kampě', () => {
  const s = bridges.kampaStairs.at(-1)!;
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    expect(collision.resolve(s.ax + t * (s.bx - s.ax), s.az + t * (s.bz - s.az), 0.35, s.ha + t * (s.hb - s.ha)).hit).toBe(false);
  }
});
