// Rampy magistrály u Těšnova leží ve skutečné výšce: chodník a ulice vedou pod nimi, v pruzích není schod.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { nextTurn } from '../lib/nextTurn';

const read = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(read('world/base.bin'));
let terrain: Terrain, collision: Collision;
beforeAll(async () => {
  await nextTurn();
  const grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base); levelStreetGround(grid);
  terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
});
beforeAll(async () => { await nextTurn(); collision = new Collision(terrain, new Bridges(base, terrain), [], []); });

/** Projde lomenou čáru po 0,2 m; `off` = odsazení od osy doprava. Vrací největší skok a krajní výšky. */
function walk(points: number[][], off: number) {
  // Odsazená čára je souvislá: v lomu vede bod po ose úhlu, jinak by na spádu poskočil o půl metru.
  const right = (i: number) => {
    const [ax, az] = points[i], [bx, bz] = points[i + 1], length = Math.hypot(bx - ax, bz - az);
    return [-(bz - az) / length, (bx - ax) / length];
  };
  const shifted = points.map(([x, z], i) => {
    const a = right(Math.max(0, i - 1)), b = right(Math.min(points.length - 2, i));
    const k = off / (1 + a[0] * b[0] + a[1] * b[1]);
    return [x + (a[0] + b[0]) * k, z + (a[1] + b[1]) * k];
  });
  let y = collision.groundAt(shifted[0][0], shifted[0][1]).y, step = 0, lo = y, hi = y;
  for (let i = 0; i + 1 < shifted.length; i++) {
    const [ax, az] = shifted[i], [bx, bz] = shifted[i + 1], length = Math.hypot(bx - ax, bz - az);
    for (let s = 0; s < length; s += .2) {
      const next = collision.groundAt(ax + (bx - ax) * s / length, az + (bz - az) * s / length, y).y;
      step = Math.max(step, Math.abs(next - y));
      y = next; lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
  }
  return { step, lo, hi };
}

// Osy z OpenStreetMap od země na Klimentské po konec na Wilsonově.
// Jižní rampa na východě klesá k zemi: hned za ní křižuje tramvajová trať, která ve hře jede po terénu.
const lanes: [string, number[][]][] = [
  ['jižní rampa', [[1073.8, -563.7], [1095.8, -563.6], [1105.3, -563], [1117.4, -560.3], [1129.8, -552.6], [1139, -541.8], [1145.2, -529.7]]],
  ['severní rampa', [[1073.8, -563.7], [1095.1, -567.9], [1104.2, -570.7], [1117.6, -577.7], [1125.9, -587.7], [1131.2, -600], [1136.2, -619.9]]],
];

describe('rampy u Těšnova', () => {
  it('vedle ramp stojí chodec na zemi, ne na neviditelné ploše ve vzduchu', () => {
    const axis = (points: number[][], x: number, z: number) => Math.min(...points.slice(1).map(([bx, bz], i) => {
      const [ax, az] = points[i], length = (bx - ax) ** 2 + (bz - az) ** 2;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / length));
      return Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
    }));
    const raised: string[] = [];
    for (let x = 1060; x <= 1150; x += .5) for (let z = -625; z <= -525; z += .5) {
      // Pás od 0,6 m za hranou desky (poloviční šířka 3,7 m) do 4 m za ní, od obou ramp.
      const d = Math.min(...lanes.map(([, points]) => axis(points, x, z)));
      if (d < 4.3 || d > 7.7) continue;
      const ground = terrain.heightAt(x, z);
      if (collision.feetAt(x, z, ground + .5) - ground > .05) raised.push(`${x},${z}`);
    }
    expect(raised).toEqual([]);
  });
  it('nad tramvajovou tratí za jižní rampou žádná deska není', () => {
    for (const [x, z] of [[1141.8, -536.3], [1143.5, -533]]) expect(collision.groundAt(x, z, 20).bridge).toBe(false);
  });
  for (const [name, points] of lanes) for (const off of [-1.5, 0, 1.5]) for (const back of [false, true]) {
    it(`${name}, odsazení ${off}${back ? ' zpět' : ''}: v pruhu není schod`, () => {
      const { step, hi } = walk(back ? [...points].reverse() : points, off);
      expect(step).toBeLessThanOrEqual(.05);
      expect(hi).toBeGreaterThan(4.9);
    });
  }
  for (const [name, points, top] of [
    ['chodník 1535623018', [[1115.6, -592], [1115.7, -568.3], [1118.2, -547.2], [1118.6, -535]], 2.5],
    // Pěšina podél severní hrany severní rampy: s přidaným chodníkem z ní postava vyskočila 1,19 m na desku.
    ['pěšina 172857870', [[1044.4, -569.4], [1101.8, -576], [1101.9, -592.2]], 4.2],
    ['ulice Těšnov', [[1121, -610], [1125.6, -545.7], [1126, -530]], 2.5],
  ] as const) it(`${name} vede po zemi a na rampu nevyskočí`, () => {
    for (const line of [points, [...points].reverse()]) {
      const { step, hi } = walk(line.map(p => [...p]), 0);
      expect(step).toBeLessThanOrEqual(.05);
      expect(hi).toBeLessThan(top);
    }
  });
});
