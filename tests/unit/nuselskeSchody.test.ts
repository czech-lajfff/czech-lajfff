// Nuselské schody: dvě železniční koleje nad Bělehradskou (highDecks.ts). Desky jsou vodorovné ve výšce náspu,
// pod nimi projede tramvaj se svým vedením a koleje navazují na zem bez schodu.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import { trainTrack } from '../../src/transit/railPaths';
import { TramOverhead } from '../../src/transit/tramOverhead';
import type { LoadedTile } from '../../src/world/WorldStream';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { contactHeight } from '../../src/transit/tramWireHeight';
import { Collision } from '../../src/world/Collision';
import { RAIL_DECK_IDS, highDeck } from '../../src/world/highDecks';
import { builtSolidParapets } from '../lib/solid-parapets';

const DECKS = RAIL_DECK_IDS;
const SLAB = .45;

describe('Nuselské schody', () => {
  let world: Awaited<ReturnType<typeof builtSolidParapets>>;
  const bytes = (file: string) => new Uint8Array(readFileSync(new URL('../../public/data/world/' + file, import.meta.url))).buffer;
  const { rails, roads } = decodeTile(bytes('t_2_4.bin'));
  const decks = decodeBase(bytes('base.bin')).bridgeRails;
  beforeAll(async () => { world = await builtSolidParapets(); }, 120_000);

  /** body po metru podél cesty */
  const along = (p: ArrayLike<number>) => {
    const out: [number, number][] = [];
    for (let i = 2; i < p.length; i += 2) {
      const length = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
      for (let s = 0; s < length; s++) out.push([p[i - 2] + (p[i] - p[i - 2]) * s / length, p[i - 1] + (p[i + 1] - p[i - 1]) * s / length]);
    }
    return out;
  };

  it('obě desky jsou vodorovné ve výšce náspu', () => {
    for (const [id, z0, z1, x] of [[25172641, 2147, 2177, 1107], [158905790, 2139, 2172, 1099.5]]) {
      for (let z = z0; z <= z1; z += 2) expect(world.bridges.deckAt(x, z, undefined, id)).toBeCloseTo(21.45, 1);
    }
  });

  it('tramvaj pod mosty má aspoň 4,5 m a drát zůstane pod deskou', () => {
    let clearance = Infinity;
    for (const rail of rails.filter((r) => r.id === 482493036 || r.id === 482806994)) for (const [x, z] of along(rail.p)) {
      for (const id of DECKS) {
        const deck = world.bridges.deckAt(x, z, undefined, id);
        if (deck === null) continue;
        const street = world.terrain.heightAt(x, z);
        clearance = Math.min(clearance, deck - SLAB - street);
        expect(street + contactHeight(x, z)).toBeLessThan(deck - SLAB - .1);
      }
    }
    expect(clearance).toBeGreaterThan(4.5);
    expect(clearance).toBeLessThan(6);
  });

  it('převěsy a závěsy u mostů zůstanou pod deskami', () => {
    const tile = { key: '2,4', tx: 2, tz: 4, data: { rails } } as unknown as LoadedTile;
    const oh = new TramOverhead({
      terrain: world.terrain,
      collision: { bridges: world.bridges, standAt: (x: number, z: number) => world.terrain.heightAt(x, z), groundAt: (x: number, z: number) => ({ y: world.terrain.heightAt(x, z) }) },
      world: { onTileLoaded: [], onTileUnloaded: [], forEachTile: (f: (t: LoadedTile) => void) => f(tile), tilesNear: () => [tile] },
    } as unknown as GameCtx);
    oh.update(new THREE.Vector3(1103, world.terrain.heightAt(1103, 2160) + 2, 2160));
    const lines = oh.group.children.find((c) => c instanceof THREE.LineSegments) as THREE.LineSegments;
    const p = lines.geometry.getAttribute('position');
    let checked = 0;
    for (let i = 0; i < p.count; i += 2) for (let k = 0; k <= 100; k++) {
      const x = p.getX(i) + (p.getX(i + 1) - p.getX(i)) * k / 100, y = p.getY(i) + (p.getY(i + 1) - p.getY(i)) * k / 100,
        z = p.getZ(i) + (p.getZ(i + 1) - p.getZ(i)) * k / 100;
      for (const id of DECKS) {
        const deck = world.bridges.deckAt(x, z, undefined, id);
        if (deck === null) continue;
        checked++;
        expect(y, `drát u ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(deck - SLAB - .05);
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('opěry pod nájezdy nestojí v Bělehradské ani na tramvajové trati', () => {
    const street = [...roads.filter((r) => r.id === 133626180 || r.id === 133626182), ...rails.filter((r) => r.id === 482493036 || r.id === 482806994)];
    for (const id of [25172641, 158905790]) {
      const rail = decks.find((r) => r.id === id)!;
      const pieces = highDeck(id, rail.p, 2, world.terrain)!.approaches.flat();
      expect(pieces.length).toBeGreaterThan(0);
      for (const way of street) for (const [x, z] of along(way.p)) for (const p of pieces) {
        const dx = p.bx - p.ax, dz = p.bz - p.az, t = Math.max(0, Math.min(1, ((x - p.ax) * dx + (z - p.az) * dz) / (dx * dx + dz * dz || 1)));
        expect(Math.hypot(x - p.ax - dx * t, z - p.az - dz * t), `${way.id} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThan(4);
      }
    }
  });

  it('koleje na násep navazují plynule', () => {
    // body od severu k jihu po obou kolejích; přes 10 m nejvýš 4 % (násep sám klesá podle DMR 5G až o 3,8 %)
    for (const line of [[1087, 2055, 1099, 2093, 1104, 2116, 1107, 2147, 1106, 2177, 1103, 2205, 1095, 2234, 1084, 2264],
      [1080, 2053, 1090, 2087, 1096, 2115, 1099, 2139, 1099, 2172, 1096, 2200, 1090, 2225, 1077, 2261]]) {
      const points = along(line).map(([x, z]) => ({ x, z, y: world.bridges.deckAt(x, z) ?? world.terrain.heightAt(x, z) }));
      for (let i = 10; i < points.length; i++) {
        expect(Math.abs(points[i].y - points[i - 10].y) / 10, `z ${points[i].z.toFixed(0)}`).toBeLessThan(.045);
      }
      for (let i = 1; i < points.length; i++) expect(Math.abs(points[i].y - points[i - 1].y)).toBeLessThan(.2);
    }
  });

  // Severní směr jel 2 m vedle osy desky, u hrany z ní spadl o 5 m na silnici.
  it('vlaky jedou přes mosty po deskách a nikde nevyskočí', () => {
    const collision = new Collision(world.terrain, world.bridges, [], [], []);
    let checked = 0;
    for (const route of JSON.parse(readFileSync('public/data/transit.json', 'utf8')).routes.filter((r: any) => r.mode === 'rail'))
      for (const v of route.variants) {
        let y: number | undefined;
        for (const [x, z] of along(trainTrack(route, v).p)) {
          if (x < 1080 || x > 1125 || z < 2100 || z > 2230) continue;
          const next = collision.groundAt(x, z, y === undefined ? Infinity : y + 2).y;
          if (y !== undefined) expect(Math.abs(next - y), `${route.short}/${v.dir} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(.15);
          expect(next, `${route.short}/${v.dir} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThan(20.5);
          y = next; checked++;
        }
      }
    expect(checked).toBeGreaterThan(500);
  });
});
