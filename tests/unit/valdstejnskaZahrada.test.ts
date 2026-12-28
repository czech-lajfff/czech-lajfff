import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { layoutLamps } from '../../src/city/lampLayout';
import { inWallensteinLoggia, SALA_TERRENA } from '../../src/world/wallensteinGarden';
import { WALLENSTEIN_FOUNTAIN_WATER, WALLENSTEIN_ORIGIN } from '../../src/world/landmarkRules';
import { paintGround } from '../../src/world/groundPaint';

it('lampa pod zastřešenou lodžií Valdštejnské saly terreny je vyloučena, ostatní lampy kolem zůstávají', () => {
  const buf = Uint8Array.from(readFileSync('public/data/world/t_-3_-1.bin')).buffer;
  const tile = decodeTile(buf);
  const lamps = layoutLamps(tile.roads, tile.areas, {});
  const inside = lamps.filter((l) => inWallensteinLoggia(l.x, l.z));
  expect(inside).toHaveLength(1);
  // Ověř, že sousední lampy těsně za okrajem lodžie zůstanou zachované.
  const [ox, oz] = WALLENSTEIN_ORIGIN;
  const hx = SALA_TERRENA.width / 2, hz = SALA_TERRENA.length / 2;
  expect(inWallensteinLoggia(ox + SALA_TERRENA.x + hx - 0.1, oz + SALA_TERRENA.z)).toBe(true);
  expect(inWallensteinLoggia(ox + SALA_TERRENA.x + hx + 0.1, oz + SALA_TERRENA.z)).toBe(false);
  expect(inWallensteinLoggia(ox + SALA_TERRENA.x, oz + SALA_TERRENA.z + hz + 0.5)).toBe(false);
  expect(inWallensteinLoggia(-1087.8, -246.4)).toBe(false);
});

it('OSM vodní plochy Venušiny a Herkulovy kašny jsou vyřazeny z obecného meshe vody i z malování terénu', () => {
  const buf = Uint8Array.from(readFileSync('public/data/world/base.bin')).buffer;
  const base = decodeBase(buf);
  const ids = new Set(base.water.map((a) => a.id));
  for (const id of WALLENSTEIN_FOUNTAIN_WATER) expect(ids.has(id)).toBe(true);
  const kept = base.water.filter((a) => !WALLENSTEIN_FOUNTAIN_WATER.has(a.id));
  expect(base.water.length - kept.length).toBe(2);

  // paintGround musí oba polygony přeskočit (shodné příkazy kreslení jako bez nich) a jinou vodu dál malovat.
  const run = (areas: typeof base.water) => {
    const calls: string[] = [];
    const fakeCtx = new Proxy({ fillStyle: '', strokeStyle: '', lineWidth: 1, canvas: { ownerDocument: null } } as Record<string, unknown>, {
      get(target, prop) {
        if (prop in target) return target[prop as string];
        return (...args: unknown[]) => { calls.push(`${String(prop)}(${args.length})`); };
      },
    });
    paintGround(fakeCtx as unknown as CanvasRenderingContext2D, { minX: -1100, minZ: -350, maxX: -940, maxZ: -250 }, 256, {
      areas, roads: [], rails: [], buildings: [],
    });
    return calls;
  };
  const fountains = base.water.filter((a) => WALLENSTEIN_FOUNTAIN_WATER.has(a.id));
  const empty = run([]);
  expect(run(fountains)).toEqual(empty);
  const other = { ...fountains[0], id: 999999999 };
  expect(run([other]).length).toBeGreaterThan(empty.length);
});
